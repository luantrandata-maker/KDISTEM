// Danh sách bài giảng theo chủ đề (191, chốt 05/12): một bảng dùng chung cho KDI, Sở / Phòng, trường và kho bài giảng của giáo viên.
// Bài giảng KDI (library_items kind lesson) và bài giảng giáo viên (lesson_plans) cùng gắn chủ đề; cây Loại CT › Khối theo chủ đề.
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { groupTable, useGroupSel } from '../../components/GroupTree'
import { ContentCard } from '../../components/ContentCard'
import { coverStyle } from '../../components/Cover'
import { Icon } from '../../components/Icon'
import { gradeNums, useSource } from '../../components/SourceSwitch'
import { ViewToggle, useViewMode } from '../../components/ViewToggle'
import { asLesson, lessonStats } from '../../lib/lessonBlocks'
import { gradeName } from '../../lib/eduLevels'
import { trackLabel, useStemTracks } from '../../lib/stemTracks'
import { PROGRAM_COLOR } from '../teacher/common'

export type LessonScope = 'kdi' | 'dept' | 'school' | 'shelf'
export type LessonRow = {
  id: string; src: 'lib' | 'plan'; title: string; topic_id: string | null; status: string; updated_at: string
  org_id: string | null; teacher: string | null; teacher_id: string | null; template: boolean; fromKdi: boolean; grade: number | null; track: string | null; topic: string | null
  /** Cho dạng Thẻ: mọi khối của bài, ảnh bìa, số khối nội dung / slide */
  grades: number[]; cover_url: string | null; lesson: any; slides: number
}
type Topic = { id: string; title: string; grade: number; module_id: string }

const ST: Record<string, [string, string]> = {
  draft: ['Nháp', ''], editing: ['Đang soạn', 'warn'], pending: ['Chờ duyệt', 'warn'], approved: ['Đã duyệt', 'good'],
  published: ['Đã ban hành', 'good'], rejected: ['Bị trả lại', 'bad'], archived: ['Đã thu hồi', ''],
}
const stText = (s: string) => ST[s]?.[0] ?? s
const firstGrade = (g: string | null) => { const n = parseInt(String(g ?? '').split(/[,\s-]/)[0], 10); return Number.isFinite(n) ? n : null }

/** Nạp bài giảng theo phạm vi: KDI thấy tất cả; Sở chỉ bài đã ban hành; trường bài của trường; kho của giáo viên = bài KDI + bài đồng nghiệp đã ban hành */
export function useLessons(scope: LessonScope, orgId: string | null, teacherId?: string | null, reload = 0) {
  const [rows, setRows] = useState<LessonRow[] | null>(null)
  const [orgs, setOrgs] = useState<Map<string, string>>(new Map())
  useEffect(() => {
    let off = false
    ;(async () => {
      const [tp, md, pl, li] = await Promise.all([
        fetchAll(() => supabase.from('program_topics').select('id, title, grade, module_id').order('id')),
        supabase.from('program_modules').select('id, track_code'),
        fetchAll(() => supabase.from('lesson_plans').select('id, org_id, teacher_id, title, grades, program, status, is_template, library_item_id, topic_id, draft_of, updated_at, cover_url, lesson, slides, teachers(full_name)')
          .is('draft_of', null).order('updated_at', { ascending: false }).order('id')),
        scope === 'kdi' || scope === 'shelf'
          ? fetchAll(() => supabase.from('library_items').select('id, title, grades, program, status, topic_id, updated_at').eq('kind', 'lesson').order('updated_at', { ascending: false }).order('id'))
          : Promise.resolve({ data: [] as any[] }),
      ])
      if (off) return
      const trackOf = new Map(((md.data ?? []) as { id: string; track_code: string }[]).map(m => [m.id, m.track_code]))
      const topic = new Map(((tp.data ?? []) as Topic[]).map(t => [t.id, t]))
      const base = (x: any) => { const t = x.topic_id ? topic.get(x.topic_id) : undefined
        return { topic_id: x.topic_id ?? null, topic: t?.title ?? null, grade: t?.grade ?? firstGrade(x.grades), track: (t && trackOf.get(t.module_id)) ?? x.program ?? null,
          grades: gradeNums(x.grades).length ? gradeNums(x.grades) : t ? [t.grade] : [], cover_url: x.cover_url ?? null, lesson: x.lesson ?? null, slides: Array.isArray(x.slides) ? x.slides.length : 0 } }
      let plans = ((pl.data ?? []) as any[]).filter(p => !p.draft_of)
      if (scope === 'dept') plans = plans.filter(p => p.status === 'published' && !p.is_template)
      if (scope === 'school') plans = plans.filter(p => p.org_id === orgId && !p.is_template)
      if (scope === 'shelf') plans = plans.filter(p => p.teacher_id !== teacherId && (p.status === 'published' || p.is_template))
      if (scope === 'kdi') plans = plans.filter(p => !p.is_template)
      const lib = ((li.data ?? []) as any[]).filter(x => scope === 'kdi' || x.status === 'published')
      // 22/12: chỉ đọc tên các trường có bài (đọc cả bảng organizations bị cắt ở 1.000 dòng → cột Trường trống)
      const oids = [...new Set(plans.map(p => p.org_id).filter(Boolean))] as string[]
      const og = (scope === 'kdi' || scope === 'dept') && oids.length ? await supabase.from('organizations').select('id, name').in('id', oids) : { data: [] as any[] }
      if (off) return
      setOrgs(new Map(((og.data ?? []) as { id: string; name: string }[]).map(o => [o.id, o.name])))
      setRows([
        ...lib.map(x => ({ id: x.id, src: 'lib' as const, title: x.title, status: x.status, updated_at: x.updated_at, org_id: null, teacher: null, teacher_id: null, template: false, fromKdi: false, ...base(x) })),
        ...plans.map(p => ({ id: p.id, src: 'plan' as const, title: p.title, status: p.status, updated_at: p.updated_at, org_id: p.org_id, teacher: p.teachers?.full_name ?? null,
          teacher_id: p.teacher_id, template: !!p.is_template, fromKdi: !!p.library_item_id, ...base(p) })),
      ])
    })()
    return () => { off = true }
  }, [scope, orgId, teacherId, reload])
  return { rows, orgs }
}

export function LessonList({ scope, orgId, teacherId, onOpen, reload = 0, id }: {
  scope: LessonScope; orgId: string | null; teacherId?: string | null; onOpen: (r: LessonRow) => void; reload?: number; id?: string
}) {
  const { rows, orgs } = useLessons(scope, orgId, teacherId, reload)
  const { tracks } = useStemTracks()
  const [sel, setSel] = useGroupSel('lessons-' + scope)
  const [mode, setMode] = useViewMode('lessons-' + scope, scope === 'shelf' ? 'cards' : 'list', true)
  const trName = (c: string) => tracks.find(t => t.code === c)?.name ?? trackLabel(c)
  const who = (r: LessonRow) => r.src === 'lib' ? 'KDI' : r.template ? 'Mẫu của trường' : r.teacher ?? '—'
  const cols = useMemo(() => {
    const c: (Col<LessonRow> | false)[] = [
      { key: 'title', label: 'Bài giảng', fixed: true, text: r => r.title, cell: r => <b title={r.fromKdi ? 'Bản riêng từ bài giảng KDI' : undefined}>{r.title}</b> },
      // 22/12: Trạng thái ngay sau tên (trước đây nằm ngoài màn, phải kéo ngang)
      scope !== 'dept' && scope !== 'shelf' && { key: 'st', label: 'Trạng thái', thClass: 'c-fit', text: r => stText(r.status),
        cell: r => <span className={'pill ' + (ST[r.status]?.[1] ?? '')}>{stText(r.status)}</span> },
      { key: 'topic', label: 'Chủ đề', text: r => r.topic ?? 'Chưa gắn chủ đề',
        cell: r => r.topic ? <span className="nw">{r.topic}</span> : <span className="pill warn">Chưa gắn chủ đề</span> },
      { key: 'grade', label: 'Khối', thClass: 'c-fit', values: r => r.grades.map(g => gradeName(g)), text: r => r.grade != null ? gradeName(r.grade) : '', cell: r => r.grade != null ? gradeName(r.grade) : '—' },
      { key: 'track', label: 'Loại CT', thClass: 'c-fit', text: r => r.track ? trName(r.track) : '',
        cell: r => r.track ? <span className="nw"><span className="progdot" style={{ background: PROGRAM_COLOR[r.track] }} />{trName(r.track)}</span> : '—' },
      scope !== 'dept' && { key: 'who', label: 'Người soạn', thClass: 'c-fit', text: who,
        cell: r => r.src === 'lib' ? <span className="pill good">KDI</span> : <span className="nw">{who(r)}</span> },
      scope === 'dept' && { key: 'who', label: 'Giáo viên', thClass: 'c-fit', text: who, cell: r => <span className="nw">{who(r)}</span> },
      (scope === 'kdi' || scope === 'dept') && { key: 'org', label: 'Trường', thClass: 'c-fit', text: r => r.org_id ? orgs.get(r.org_id) ?? '' : '',
        cell: r => r.org_id ? <span className="nw">{orgs.get(r.org_id) ?? '—'}</span> : '—' },
      { key: 'upd', label: 'Cập nhật', thClass: 'c-fit', text: r => r.updated_at.slice(0, 10),
        cell: r => <span className="nw">{new Date(r.updated_at).toLocaleDateString('vi-VN')}</span> },
    ]
    return c.filter(Boolean) as Col<LessonRow>[]
  }, [scope, orgs, tracks])
  const source = useSource<LessonRow>(r => r.src === 'lib', { init: 'all', mine: 'Của KDI', shared: 'Các trường' })   // chỉ dùng ở cổng KDI
  const byTrack = groupTable<LessonRow>(r => [r.track ?? '', r.grade != null ? String(r.grade) : undefined],
    { sel, onSel: setSel, label: 'Loại CT › Khối', unit: 'bài' },
    { label1: k => trName(k), label2: k => gradeName(+k), sort2: k => k.padStart(2, '0'), none: 'Chưa gắn chủ đề' })
  return <DataTable fit id={id ?? 'lessons-' + scope} rows={rows ?? []} rowKey={r => r.src + r.id} cols={cols} noun="bài giảng" onRow={onOpen}
    empty={rows ? 'Chưa có bài giảng.' : 'Đang tải…'}
    right={<ViewToggle value={mode} onChange={setMode} />} cardFilters={['grade', 'track', 'who', ...(scope === 'kdi' || scope === 'dept' ? ['org'] : []), ...(scope === 'school' || scope === 'kdi' ? ['st'] : [])]}
    cards={mode === 'cards' ? list => <div className="egrid">{list.map(r => { const st = lessonStats(asLesson(r.lesson))
      return <ContentCard key={r.src + r.id} title={r.title} bg={coverStyle({ cover_url: r.cover_url, lesson: r.lesson, program: r.track }, true)} label={r.track ? trName(r.track) : undefined} grades={r.grades} onOpen={() => onOpen(r)}
        meta={[r.topic ?? 'Chưa gắn chủ đề', st.blocks ? `${st.blocks} khối` : r.slides ? `${r.slides} slide` : ''].filter(Boolean).join(' · ')}
        foot={<>{scope !== 'dept' && scope !== 'shelf' && <span className={'pill ' + (ST[r.status]?.[1] ?? '')}>{stText(r.status)}</span>}
          <small className="ecwho" title={who(r)}><Icon n="user" size={13} /> {who(r)}{r.org_id && orgs.get(r.org_id) ? ' · ' + orgs.get(r.org_id) : ''}</small></>} /> })}</div> : undefined}
    tidy tree={scope === 'kdi' ? (a, b) => source.tree(a, b, mode === 'cards' ? undefined : byTrack) : mode === 'cards' ? undefined : byTrack} />
}

/** Tên chủ đề theo id (thẻ bài giảng của giáo viên) */
export function useTopicNames() {
  const [m, setM] = useState<Map<string, string>>(new Map())
  useEffect(() => { supabase.from('program_topics').select('id, title').then(({ data }) => setM(new Map(((data ?? []) as { id: string; title: string }[]).map(t => [t.id, t.title])))) }, [])
  return (id: string) => m.get(id) ?? 'Chủ đề'
}

/** Chọn chủ đề cho bài giảng (191): nhóm theo Loại CT, mỗi dòng "Khối N · tên chủ đề"; có khối thì chỉ hiện chủ đề các khối đó */
/** Chọn chủ đề; onChange trả kèm loại chương trình, khối và các môn của chủ đề (môn chính đứng đầu) để form tự điền */
export function TopicPicker({ value, onChange, grades, disabled }: { value: string | null; onChange: (id: string | null, track: string | null, grade: number | null, subjects?: string[]) => void; grades?: number[]; disabled?: boolean }) {
  const [list, setList] = useState<{ id: string; title: string; grade: number; track: string; subjects: string[] }[]>([])
  const { tracks } = useStemTracks()
  useEffect(() => {
    Promise.all([supabase.from('program_topics').select('id, title, grade, module_id, seq, main_subject, subjects').eq('active', true), supabase.from('program_modules').select('id, track_code')]).then(([t, m]) => {
      const tr = new Map(((m.data ?? []) as { id: string; track_code: string }[]).map(x => [x.id, x.track_code]))
      setList(((t.data ?? []) as (Topic & { seq: number; main_subject?: string | null; subjects?: string[] | null })[]).map(x => ({ id: x.id, title: x.title, grade: x.grade, track: tr.get(x.module_id) ?? '', seq: x.seq,
        subjects: [...new Set([x.main_subject, ...(x.subjects ?? [])].filter((v): v is string => !!v))] }))
        .sort((a, b) => a.track.localeCompare(b.track) || a.grade - b.grade || (a as any).seq - (b as any).seq))
    })
  }, [])
  const shown = list.filter(x => !grades?.length || grades.includes(x.grade) || x.id === value)
  const groups = [...new Set(shown.map(x => x.track))]
  return <select value={value ?? ''} disabled={disabled} aria-label="Chủ đề" onChange={e => { const x = list.find(y => y.id === e.target.value); onChange(x?.id ?? null, x?.track || null, x?.grade ?? null, x?.subjects) }}>
    <option value="">— Chưa gắn chủ đề —</option>
    {groups.map(g => <optgroup key={g} label={tracks.find(t => t.code === g)?.name ?? trackLabel(g)}>
      {shown.filter(x => x.track === g).map(x => <option key={x.id} value={x.id}>{gradeName(x.grade)} · {x.title}</option>)}</optgroup>)}
  </select>
}
