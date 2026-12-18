// Phân hệ 2 · Tổ chức đào tạo › Giáo viên tham gia (menu đào tạo 18/12, thay tab Giám sát của KDI).
// Một chỗ duyệt danh sách / số lượng giáo viên của mọi đợt: mỗi dòng một trường × đợt, nút lọc nhanh "Chờ duyệt · n".
// Bấm dòng mở khung phải: thông tin, giáo viên (danh sách) hoặc số lượng, Duyệt / Trả lại (lý do) bằng training_plan_review (cùng hàm với tab
// Giáo viên tham gia trong đợt), "Mở đợt ›" sang đúng đợt + trường. Chỉnh sửa danh sách vẫn làm trong đợt.
import { useEffect, useMemo, useState } from 'react'
import { fetchAll, supabase } from '../../lib/supabase'
import { DataTable, type Col } from '../../components/DataTable'
import { SplitPane, SpInfo, SpSection } from '../../components/SplitPane'
import { askPlanOpen } from './openTarget'
import { ORG_ST2, modeOf, type PtOrg, type RecMode } from './PlanTeachers'

type Plan = { id: string; plan_code: string | null; name: string; year_name: string | null; starts_on: string | null; ends_on: string | null; record_mode: RecMode | null; status: string }
type Enr = { plan_id: string; teacher_id: string; source: string | null; teachers: { full_name: string; subject: string | null; org_id: string } | null }
type Row = PtOrg & { key: string; plan: Plan | undefined; org: string; mode: RecMode; n: number }

const MODE_L: Record<RecMode, string> = { list: 'Danh sách', count: 'Số lượng' }
const SRC: Record<string, string> = { self: 'Tự đăng ký', admin: 'KDI thêm', school: 'Trường chọn' }
const vn = (s: string | null) => s ? new Date(s).toLocaleDateString('vi-VN') : '—'
const vnt = (s: string | null) => s ? new Date(s).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '—'
const errText = (m: string) => /42501|permission|quyền/i.test(m) ? 'Bạn không có quyền thao tác này.' : m

export function TrainingParticipantsPage({ go }: { go?: (page: string) => void }) {
  const [rk, setRk] = useState(0)
  const [orgs, setOrgs] = useState<PtOrg[] | null>(null)
  const [plans, setPlans] = useState<Map<string, Plan>>(new Map())
  const [names, setNames] = useState<Map<string, string>>(new Map())
  const [enr, setEnr] = useState<Enr[]>([])
  const [only, setOnly] = useState<boolean | null>(null)      // null = mặc định: bật khi có dòng chờ duyệt
  const [open, setOpen] = useState<string | null>(null)
  const [msg, setMsg] = useState<[string, boolean] | null>(null)
  const [busy, setBusy] = useState(false)
  const [ret, setRet] = useState<string | null>(null)      // đang nhập lý do trả lại (khung phải, không dùng prompt)

  useEffect(() => {
    let off = false
    ;(async () => {
      const o = ((await fetchAll<PtOrg>(() => supabase.from('training_plan_orgs')
        .select('plan_id, org_id, quota, status, note, submitted_at, decided_at, record_mode, headcount, cert_count'))).data ?? []) as PtOrg[]
      const pids = [...new Set(o.map(x => x.plan_id))], oids = [...new Set(o.map(x => x.org_id))]
      const [p, n, e] = await Promise.all([
        pids.length ? supabase.from('training_plans').select('id, plan_code, name, year_name, starts_on, ends_on, record_mode, status').in('id', pids) : { data: [] },
        oids.length ? supabase.from('organizations').select('id, name').in('id', oids) : { data: [] },
        pids.length ? fetchAll(() => supabase.from('training_enrollments').select('plan_id, teacher_id, source, teachers(full_name, subject, org_id)').in('plan_id', pids)) : { data: [] },
      ])
      if (off) return
      setPlans(new Map(((p.data ?? []) as Plan[]).map(x => [x.id, x])))
      setNames(new Map(((n.data ?? []) as { id: string; name: string }[]).map(x => [x.id, x.name])))
      setEnr(((e.data ?? []) as unknown) as Enr[]); setOrgs(o)
    })()
    return () => { off = true }
  }, [rk])

  const rows: Row[] = useMemo(() => (orgs ?? []).map(o => {
    const plan = plans.get(o.plan_id), mode = modeOf(o, plan?.record_mode)
    const n = mode === 'count' ? (o.headcount ?? 0) : enr.filter(x => x.plan_id === o.plan_id && x.teachers?.org_id === o.org_id).length
    return { ...o, key: o.plan_id + ':' + o.org_id, plan, org: names.get(o.org_id) ?? '…', mode, n }
  }).sort((a, b) => (a.status === 'submitted' ? 0 : 1) - (b.status === 'submitted' ? 0 : 1) || (b.submitted_at ?? '').localeCompare(a.submitted_at ?? '')
    || a.org.localeCompare(b.org, 'vi')), [orgs, plans, names, enr])
  const nWait = rows.filter(r => r.status === 'submitted').length
  const onlyWait = only ?? nWait > 0
  const shown = onlyWait ? rows.filter(r => r.status === 'submitted') : rows
  const cur = open ? rows.find(r => r.key === open) : undefined

  async function review(r: Row, ok: boolean) {
    const note = ok ? null : ret
    if (!ok && !note?.trim()) return
    setBusy(true)
    const { error } = await supabase.rpc('training_plan_review', { p_plan: r.plan_id, p_org: r.org_id, p_approve: ok, p_note: note })
    setBusy(false)
    setMsg(error ? [errText(error.message), true] : [ok ? `Đã duyệt ${r.org}.` : `Đã trả lại ${r.org}.`, false])
    if (!error) { setRet(null); setRk(k => k + 1) }
  }
  const openPlan = (r: Row) => { askPlanOpen({ plan: r.plan_id, org: r.org_id }); go?.('Kế hoạch & lịch đào tạo') }

  const cols: Col<Row>[] = [
    { key: 'org', label: 'Trường', fixed: true, text: r => r.org, cell: r => <b title={r.org}>{r.org}</b> },
    { key: 'plan', label: 'Đợt', text: r => r.plan?.name ?? '', cell: r => <span title={r.plan ? `${r.plan.plan_code ?? ''} · ${vn(r.plan.starts_on)} – ${vn(r.plan.ends_on)}` : undefined}>{r.plan?.name ?? '—'}</span> },
    { key: 'y', label: 'Năm học', off: true, text: r => r.plan?.year_name ?? '', cell: r => r.plan?.year_name ?? '—' },
    { key: 'mode', label: 'Cách ghi nhận', text: r => MODE_L[r.mode], cell: r => MODE_L[r.mode] },
    { key: 'n', label: 'Số GV', num: true, text: r => String(r.n), cell: r => r.n },
    { key: 'q', label: 'Chỉ tiêu', num: true, text: r => String(r.quota ?? ''), cell: r => r.quota ?? '—' },
    { key: 'at', label: 'Gửi lúc', text: r => vnt(r.submitted_at), cell: r => vnt(r.submitted_at) },
    { key: 'st', label: 'Trạng thái', vfirst: ['Chờ duyệt', 'Trả lại', 'Chờ trường chọn GV', 'Đã duyệt'], text: r => ORG_ST2[r.status][0],
      cell: r => <span className={'pill ' + ORG_ST2[r.status][1]}>{ORG_ST2[r.status][0]}</span> },
  ]

  const list = cur ? enr.filter(x => x.plan_id === cur.plan_id && x.teachers?.org_id === cur.org_id)
    .sort((a, b) => (a.teachers?.full_name ?? '').localeCompare(b.teachers?.full_name ?? '', 'vi')) : []
  const pane = cur && <SplitPane key={cur.key} title={cur.org} onClose={() => setOpen(null)}
    extra={<span className={'pill ' + ORG_ST2[cur.status][1]}>{ORG_ST2[cur.status][0]}</span>}
    actions={<>
      {cur.status === 'submitted' && <button type="button" className="primary" disabled={busy} onClick={() => review(cur, true)}>Duyệt</button>}
      {(cur.status === 'submitted' || cur.status === 'approved') && ret === null && <button type="button" className="danger" disabled={busy} onClick={() => setRet('')}>Trả lại</button>}
      {go && <button type="button" onClick={() => openPlan(cur)}>Mở đợt ›</button>}
    </>}>
    {ret !== null && <SpSection title={`Trả lại ${cur.mode === 'count' ? 'số lượng' : 'danh sách'}`}>
      <label className="field"><span>Lý do *</span><textarea rows={2} autoFocus value={ret} onChange={e => setRet(e.target.value)} /></label>
      <div className="tools"><button type="button" onClick={() => setRet(null)}>Huỷ</button>
        <button type="button" className="primary" disabled={busy || !ret.trim()} onClick={() => review(cur, false)}>Trả lại</button></div>
    </SpSection>}
    <SpInfo items={[
      ['Đợt', cur.plan?.name ?? '—'], ['Thời gian', cur.plan ? `${vn(cur.plan.starts_on)} – ${vn(cur.plan.ends_on)}` : '—'], ['Cách ghi nhận', MODE_L[cur.mode]],
      ['Chỉ tiêu', cur.quota ?? '—'], ['Gửi lúc', vnt(cur.submitted_at)], ['Duyệt / trả lại lúc', vnt(cur.decided_at)],
      ...(cur.note ? [[cur.status === 'returned' ? 'Lý do trả lại' : 'Ghi chú', cur.note] as [string, string]] : []),
    ]} />
    {cur.mode === 'count'
      ? <SpSection title="Số lượng giáo viên"><p>{cur.headcount ?? 0} giáo viên{cur.quota != null ? ` · chỉ tiêu ${cur.quota}` : ''}</p></SpSection>
      : <SpSection title={`Giáo viên (${list.length})`}>
        {list.length ? <DataTable id="gvtg-ds" simple fitCols className="ttwrap" rows={list} rowKey={x => x.teacher_id} noTools cols={[
          { key: 'n', label: 'Họ tên', fixed: true, text: x => x.teachers?.full_name ?? '', cell: x => x.teachers?.full_name ?? '—' },
          { key: 's', label: 'Môn', text: x => x.teachers?.subject ?? '', cell: x => x.teachers?.subject || '—' },
          { key: 'src', label: 'Nguồn', text: x => SRC[x.source ?? ''] ?? '', cell: x => SRC[x.source ?? ''] ?? '—' },
        ]} /> : <p className="sub">Trường chưa chọn giáo viên.</p>}
      </SpSection>}
  </SplitPane>

  return <>
    {msg && <p className={msg[1] ? 'msg' : 'sub'} role="status"><b>{msg[0]}</b></p>}
    <DataTable fit id="gv-tham-gia" rows={shown} rowKey={r => r.key} cols={cols} noun="trường" onRow={r => { setMsg(null); setRet(null); setOpen(r.key) }}
      left={nWait > 0 || onlyWait ? <button type="button" className={'tdd pcquick' + (onlyWait ? ' on' : '')} aria-pressed={onlyWait} onClick={() => setOnly(!onlyWait)}>Chờ duyệt · {nWait}</button> : undefined}
      pane={pane || null} paneCols={['org', 'plan', 'st']} selKey={open}
      empty={orgs === null ? 'Đang tải…' : onlyWait ? 'Không có danh sách chờ duyệt.' : 'Chưa có đợt nào gán trường.'} />
  </>
}
