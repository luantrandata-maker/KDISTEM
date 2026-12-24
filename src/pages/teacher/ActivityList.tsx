// Danh sách hoạt động (chốt 16/12): một bảng dùng chung cho Hoạt động của tôi, Kho hoạt động của giáo viên, trường, Sở và KDI.
// Thẻ | Bảng, lọc Nhóm (iGame · Nội dung tương tác · iWorksheet), Loại, Khối, Người soạn, Trạng thái.
import type { ReactNode } from 'react'
import { DataTable, type Col } from '../../components/DataTable'
import { ContentCard, cardBg } from '../../components/ContentCard'
import { useSource, gradeNums } from '../../components/SourceSwitch'
import { ViewToggle, useViewMode } from '../../components/ViewToggle'
import { RowMenu } from '../../components/ProTools'
import { TrackName } from '../../components/TrackName'
import { Icon } from '../../components/Icon'
import { trackName } from '../../lib/stemTracks'
import { ACT, ACT_GROUP, actGroup, countItems, unitOf, type ActGroup, type ActKind } from './activity'

export type ActItem = { id: string; org_id?: string | null; teacher_id: string | null; kind: ActKind; title: string; subject: string | null; grades: string | null
  program?: string | null; content?: any; cover_url?: string | null; is_template: boolean; status: string; updated_at?: string; teachers?: { full_name: string } | null }

const GROUP_COLOR: Record<ActGroup, string> = { game: '#c2410c', interactive: '#0f766e', worksheet: '#13428a' }
const GROUP_TINT: Record<ActGroup, string> = { game: '#fff1e8', interactive: '#e6f4f1', worksheet: '#e8eef8' }
const SIM_ICON: Record<string, string> = { circuit_series: 'bulb', circuit_parallel: 'plug', pendulum: 'clock', lever: 'scale', ruler: 'ruler', scale: 'scale', thermometer: 'thermometer' }
const KIND_ICON: Record<ActKind, string> = { quiz: 'help', truefalse: 'scale', match: 'puzzle', order: 'steps', fill: 'pencil', group: 'folders', flashcard: 'cards', worksheet: 'clipboard',
  race: 'trophy', wheel: 'wheel', teams: 'flag', timer: 'hourglass', sim: 'atom', short: 'textbox', labelimg: 'image', hotspot: 'target', memory: 'cards', crossword: 'grid', wordsearch: 'eye', hangman: 'textbox', millionaire: 'award', poll: 'chart' }
export const actIcon = (a: { kind: ActKind; content?: any }) => a.kind === 'sim' ? SIM_ICON[a.content?.model] ?? 'atom' : KIND_ICON[a.kind] ?? 'puzzle'
export const ActStatus = ({ s }: { s: string }) => <span className={'pill ' + (s === 'published' ? 'good' : '')}>{s === 'published' ? 'Đã ban hành' : 'Nháp'}</span>
const fmt = (d?: string) => d ? new Date(d).toLocaleDateString('vi-VN') : '—'

export function ActivityList<T extends ActItem>({ id, rows, loaded = true, scope, orgId, teacherId, orgName, onOpen, menu, empty }: {
  id: string; rows: T[]; loaded?: boolean; scope: 'teacher' | 'school' | 'dept' | 'kdi'; orgId: string | null; teacherId?: string | null
  /** Tên đơn vị (Sở, KDI): thêm cột + lọc Đơn vị */
  orgName?: (id: string) => string
  onOpen: (a: T) => void; menu?: (a: T) => { label: string; danger?: boolean; onClick: () => void }[]; empty?: ReactNode
}) {
  const [mode, setMode] = useViewMode(id, scope === 'teacher' ? 'cards' : 'list', true)
  const isMine = (a: T) => scope === 'kdi' ? a.org_id === orgId : scope === 'teacher' && a.teacher_id === teacherId && !a.is_template
  const { src, tree } = useSource<T>(isMine, scope === 'kdi' ? { init: 'all', mine: 'Của KDI', shared: 'Các trường' } : undefined)
  const own = scope === 'teacher' || scope === 'kdi'
  const unit = (a: T) => a.org_id && orgName ? orgName(a.org_id) || '—' : '—'
  const who = (a: T) => scope === 'teacher' && isMine(a) ? 'Tôi' : a.teachers?.full_name ?? (scope === 'kdi' && isMine(a) ? 'KDI' : !a.is_template ? '—' : scope === 'teacher' && a.org_id !== orgId ? 'KDI' : 'Mẫu của trường')
  const st = scope !== 'dept'   // Sở chỉ thấy hoạt động đã ban hành
  const size = (a: T) => a.content ? `${countItems(a.kind, a.content)} ${unitOf(a.kind)}` : ''
  const cols: (Col<T> | false)[] = [
    { key: 'title', label: 'Hoạt động', fixed: true, text: a => a.title, cell: a => <b>{a.title}</b> },
    { key: 'group', label: 'Nhóm', off: true, text: a => ACT_GROUP[actGroup(a.kind)].label, cell: a => ACT_GROUP[actGroup(a.kind)].label },
    { key: 'kind', label: 'Loại', text: a => ACT[a.kind]?.label ?? a.kind, cell: a => <span className="nw"><Icon n={actIcon(a)} size={15} /> {ACT[a.kind]?.label ?? a.kind}</span> },
    { key: 'grade', label: 'Khối', values: a => gradeNums(a.grades).map(g => 'Khối ' + g), text: a => gradeNums(a.grades).join(', '), cell: a => gradeNums(a.grades).join(', ') || '—' },
    { key: 'subject', label: 'Môn', text: a => a.subject ?? '', cell: a => a.subject ?? '—' },
    { key: 'track', label: 'Loại CT', off: !!orgName, text: a => a.program ? trackName(a.program) : '', cell: a => a.program ? <TrackName code={a.program} /> : '—' },
    { key: 'who', label: 'Người soạn', text: who, cell: a => <span className="nw">{who(a)}</span> },
    !!orgName && { key: 'org', label: scope === 'dept' ? 'Trường' : 'Đơn vị', text: unit, cell: a => <span className="nw">{unit(a)}</span> },
    st && { key: 'st', label: 'Trạng thái', text: a => a.status === 'published' ? 'Đã ban hành' : 'Nháp', cell: a => <ActStatus s={a.status} /> },
    { key: 'upd', label: 'Cập nhật', text: a => fmt(a.updated_at), cell: a => fmt(a.updated_at) },
  ]
  return <DataTable fit id={id} rows={rows} rowKey={a => a.id} noun="hoạt động" onRow={onOpen} rowMenu={menu && (a => scope !== 'teacher' || isMine(a) ? menu(a) : [])} cols={cols.filter(Boolean) as Col<T>[]} tidy tree={own ? tree : undefined}
    right={<ViewToggle value={mode} onChange={setMode} />} cardFilters={['group', 'kind', 'grade', ...(own && src === 'mine' ? [] : orgName ? ['org'] : ['who']), ...(scope === 'teacher' && src === 'shared' ? [] : ['st'])]} empty={loaded ? empty ?? 'Chưa có hoạt động.' : 'Đang tải…'}
    cards={mode === 'cards' ? list => <div className="egrid">{list.map(a =>
      <ContentCard key={a.id} title={a.title} bg={a.cover_url ? { backgroundImage: `url("${a.cover_url}")`, backgroundSize: 'cover', backgroundPosition: 'center', color: GROUP_COLOR[actGroup(a.kind)] } : { background: GROUP_TINT[actGroup(a.kind)], color: GROUP_COLOR[actGroup(a.kind)] }} icon={actIcon(a)} big={!a.cover_url} chip={!!a.cover_url} grades={gradeNums(a.grades)} onOpen={() => onOpen(a)}
        meta={[ACT[a.kind]?.label, a.subject, size(a)].filter(Boolean).join(' · ')}
        foot={<>{st && (isMine(a) || scope !== 'teacher') && <ActStatus s={a.status} />}{isMine(a) ? <small>{fmt(a.updated_at)}</small> : <small className="ecwho" title={who(a)}><Icon n="user" size={13} /> {who(a)}{orgName ? ' · ' + unit(a) : ''}</small>}</>}
        menu={menu && (scope !== 'teacher' || isMine(a)) && <RowMenu label={a.title} items={menu(a)} />} />)}</div> : undefined} />
}
