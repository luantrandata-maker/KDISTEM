// Phân hệ 2 · Đợt › Giáo viên tham gia (chốt 12/12/2026, migration 210–211).
// Cây trường bên trái (chạy theo bộ lọc của bảng), bảng giáo viên bên phải. Mỗi trường ghi nhận theo danh sách hoặc số lượng
// (đặt ở đợt, đổi được từng trường). Trường ghi số lượng: nhập số giáo viên, gửi duyệt như danh sách.
import { useState, type ReactNode } from 'react'
import { DataTable, type Col, type TreeOut } from '../../components/DataTable'
import { GroupTree, inGroup, useGroupSel } from '../../components/GroupTree'
import { StatusSwitch } from '../../components/StatusSwitch'
import { ActionBar } from '../../components/ActionBar'
import { Chip } from '../dist/Editor'

export type RecMode = 'list' | 'count'
export type PtOrg = { plan_id: string; org_id: string; quota: number | null; decided_at: string | null; status: 'assigned' | 'submitted' | 'approved' | 'returned'; note: string | null
  submitted_at: string | null; record_mode?: RecMode | null; headcount?: number | null; cert_count?: number | null }
export type PtEnr = { plan_id: string; teacher_id: string; source?: string; units?: string[] | null; exempt_units?: string[]
  teachers: { full_name: string; subject: string | null; org_id: string } | null }

// 242 (chốt 21/12): trường Chốt danh sách là ghi danh, không còn Chờ duyệt ('submitted' máy chủ đổi thành 'approved')
export const ORG_ST2: Record<PtOrg['status'], [string, string]> = { assigned: ['Chưa chốt', ''], submitted: ['Đã chốt', 'good'], approved: ['Đã chốt', 'good'], returned: ['Trả lại', 'bad'] }
const SRC: Record<string, string> = { self: 'Tự đăng ký', admin: 'KDI thêm', school: 'Trường chọn' }
export const modeOf = (o: PtOrg | undefined, planMode: RecMode | null | undefined): RecMode => o?.record_mode ?? planMode ?? 'list'
const MODE_L: Record<RecMode, string> = { list: 'Danh sách', count: 'Số lượng' }

export function PlanTeachers({ planId, planMode, can, open, orgs, enr, names, units, onReview, onUnassign, onQuota, onRemove, onMode, onHeadcount, add }: {
  planId: string; planMode: RecMode | null | undefined; can: boolean; open: boolean
  orgs: PtOrg[]; enr: PtEnr[]; names: Map<string, string>
  /** Tổng số nội dung của đợt (để ghi "học x/y nội dung") */
  units: number
  onReview: (o: PtOrg, ok: boolean) => void; onUnassign: (o: PtOrg) => void; onQuota: (o: PtOrg, v: string) => void
  onRemove: (e: PtEnr) => void; onMode: (o: PtOrg, m: RecMode) => Promise<string | void>; onHeadcount: (o: PtOrg, n: number) => void
  /** Nút "+ Thêm giáo viên" (đặt ở góc phải hàng tab) */
  add?: ReactNode
}) {
  const [sel, setSel] = useGroupSel('pt-org:' + planId)
  const nameOf = (id: string) => names.get(id) ?? '…'
  const inPlan = new Set(orgs.map(o => o.org_id))
  const rows = enr.filter(e => e.teachers && inPlan.has(e.teachers.org_id) && modeOf(orgs.find(o => o.org_id === e.teachers!.org_id), planMode) === 'list')
  const outside = enr.filter(e => !e.teachers || !inPlan.has(e.teachers.org_id))
  const cur = sel.startsWith('a:') && orgs.some(o => 'a:' + o.org_id === sel) ? orgs.find(o => 'a:' + o.org_id === sel)! : null

  // Cây trường tự dựng: mọi trường của đợt (cả trường ghi số lượng không có dòng), số đếm theo các dòng đang khớp bộ lọc
  const tree = (shown: PtEnr[]): TreeOut<PtEnr> => {
    const n = new Map<string, number>()
    shown.forEach(e => n.set(e.teachers!.org_id, (n.get(e.teachers!.org_id) ?? 0) + 1))
    const nodes = [...orgs].sort((a, b) => nameOf(a.org_id).localeCompare(nameOf(b.org_id), 'vi')).map(o => {
      const cnt = modeOf(o, planMode) === 'count' ? (o.headcount ?? 0) : (n.get(o.org_id) ?? 0)
      return { key: o.org_id, count: cnt, label: <>{nameOf(o.org_id)}{modeOf(o, planMode) === 'count' && <span className="pill warn" title="Ghi theo số lượng" style={{ marginLeft: 6 }}>SL</span>}</> }
    })
    const total = shown.length + orgs.filter(o => modeOf(o, planMode) === 'count').reduce((a, o) => a + (o.headcount ?? 0), 0)
    return { aside: <GroupTree nodes={nodes} total={total} sel={cur ? sel : 'all'} onSel={setSel} label="Trường" unit="giáo viên" />,
      keep: e => !cur || inGroup(sel, e.teachers!.org_id) }
  }

  const cols: Col<PtEnr>[] = [
    { key: 'name', label: 'Giáo viên', fixed: true, text: e => e.teachers?.full_name ?? '', cell: e => e.teachers?.full_name ?? '—' },
    { key: 'org', label: 'Trường', text: e => nameOf(e.teachers?.org_id ?? ''), cell: e => nameOf(e.teachers?.org_id ?? '') },
    { key: 'subj', label: 'Môn', text: e => e.teachers?.subject ?? '', cell: e => e.teachers?.subject || '—' },
    { key: 'units', label: 'Nội dung', text: e => e.units ? 'Một phần' : 'Toàn bộ',
      cell: e => e.units ? `${e.units.filter(u => !e.exempt_units?.includes(u)).length}/${units}` : units ? `${units - (e.exempt_units?.length ?? 0)}/${units}` : 'Toàn bộ' },
    { key: 'ex', label: 'Miễn', text: e => e.exempt_units?.length ? 'Có miễn' : 'Không', cell: e => e.exempt_units?.length ? <span className="pill good">{e.exempt_units.length} nội dung</span> : '—' },
    { key: 'src', label: 'Nguồn', text: e => SRC[e.source ?? 'school'] ?? 'Trường chọn', cell: e => SRC[e.source ?? 'school'] ?? 'Trường chọn' },
  ]

  // Thanh của trường đang chọn trên cây: trạng thái, cách ghi nhận, chỉ tiêu, số GV (số lượng), trả lại
  const bar = cur ? (() => {
    const m = modeOf(cur, planMode), to: RecMode = m === 'list' ? 'count' : 'list'
    return <div className="ptbar">
      <b>{nameOf(cur.org_id)}</b>
      <Chip tone={ORG_ST2[cur.status][1]}>{ORG_ST2[cur.status][0]}</Chip>
      {cur.status === 'returned' && cur.note && <small className="sub">Lý do: {cur.note}</small>}
      <span className="sub">Ghi nhận:</span>
      {/* 239 (chốt 19/12): chỉ còn ghi theo danh sách; trường đang ghi số lượng thì chỉ còn nút đổi về danh sách */}
      {can && open && m === 'count' ? <StatusSwitch now={MODE_L[m]} steps={[{ label: `Đổi sang ${MODE_L[to]}`, run: () => onMode(cur, to),
        confirm: to === 'count'
          ? `Đổi ${nameOf(cur.org_id)} sang ghi theo số lượng?\n\nChỉ nhập số giáo viên tham gia, kết quả ghi theo mô-đun. Danh sách giáo viên đã chọn vẫn giữ nhưng không dùng.${cur.status === 'submitted' || cur.status === 'approved' ? '\nTrường phải chốt lại số lượng.' : ''}`
          : `Đổi ${nameOf(cur.org_id)} sang ghi theo danh sách?\n\nTrường chọn từng giáo viên.${cur.status === 'submitted' || cur.status === 'approved' ? '\nTrường phải chốt lại danh sách.' : ''}` }]} />
        : <span>{MODE_L[m]}</span>}
      <span className="sub">Chỉ tiêu:</span>
      {can && open ? <input type="number" min={0} defaultValue={cur.quota ?? ''} key={'q' + cur.org_id + cur.quota} aria-label="Chỉ tiêu của trường" className="ptnum"
        onBlur={e => { if (e.target.value !== '' && Number(e.target.value) !== cur.quota) onQuota(cur, e.target.value) }} /> : <span>{cur.quota ?? '—'}</span>}
      {m === 'count' && <><span className="sub">Số giáo viên:</span>
        {can && open ? <input type="number" min={0} defaultValue={cur.headcount ?? ''} key={'h' + cur.org_id + cur.headcount} aria-label="Số giáo viên tham gia" className="ptnum"
          onBlur={e => { const v = e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))); if (v != null && v !== cur.headcount) onHeadcount(cur, v) }} />
          : <b>{cur.headcount ?? '—'}</b>}</>}
      <span className="sp" />
      {can && <ActionBar items={[
        (cur.status === 'submitted' || cur.status === 'approved') && { key: 'back', label: 'Trả lại', onClick: () => onReview(cur, false) },
        { key: 'un', label: 'Bỏ gán trường', rank: 4, onClick: () => onUnassign(cur) },
      ]} max={2} />}
    </div>
  })() : <div className="ptbar"><span className="sub">{orgs.length} trường · {rows.length} giáo viên theo danh sách
    {orgs.some(o => modeOf(o, planMode) === 'count') && ` · ${orgs.filter(o => modeOf(o, planMode) === 'count').reduce((a, o) => a + (o.headcount ?? 0), 0)} giáo viên theo số lượng`}
    {' · '}{orgs.filter(o => o.status === 'approved' || o.status === 'submitted').length}/{orgs.length} trường đã chốt</span></div>

  return <div className="ptwrap">
    {add}
    {bar}
    <DataTable id="plan-teachers" rows={rows} cols={cols} rowKey={e => e.teacher_id} fit noun="giáo viên" tree={tree}
      rowMenu={can && open ? e => [{ label: 'Bỏ khỏi đợt', danger: true, onClick: () => onRemove(e) }] : undefined}
      empty={cur && modeOf(cur, planMode) === 'count' ? 'Trường ghi theo số lượng: không có danh sách giáo viên.' : orgs.length ? 'Chưa có giáo viên nào.' : 'Chưa gán trường nào.'} />
    {outside.length > 0 && <p className="sub" style={{ margin: 0 }}>Ngoài trường được gán: {outside.map(e => e.teachers?.full_name ?? '…').join(', ')}</p>}
  </div>
}
